// 任务管理器：应用程序 / 进程 / 性能 / 联网 / 用户，性能页跑一条会动的 CPU 曲线。
import { runtime } from '../shell/runtime.js';
import { el } from '../shell/dom.js';
import { dialog, confirmBox } from '../shell/dialog.js';

let counter = 0;

const PROCS = [
  ['System Idle Process', 'SYSTEM', 92, 28, '0'],
  ['System', 'SYSTEM', 0, 236, '4'],
  ['smss.exe', 'SYSTEM', 0, 388, '516'],
  ['csrss.exe', 'SYSTEM', 0, 3120, '1180'],
  ['winlogon.exe', 'SYSTEM', 0, 2860, '1244'],
  ['services.exe', 'SYSTEM', 0, 3120, '2384'],
  ['lsass.exe', 'SYSTEM', 0, 1280, '1176'],
  ['svchost.exe', 'SYSTEM', 0, 4620, '1420'],
  ['spoolsv.exe', 'SYSTEM', 0, 4180, '1036'],
  ['explorer.exe', 'Administrator', 2, 12840, '196'],
  ['qymusic.exe', 'Administrator', 1, 18660, '2416'],
  ['IEXPLORE.EXE', 'Administrator', 0, 20480, '3208'],
  ['TASKMGR.EXE', 'Administrator', 1, 3480, '1024'],
  ['winmine.exe', 'Administrator', 0, 3210, '880'],
  ['ctfmon.exe', 'Administrator', 0, 1640, '4'],
  ['wuauclt.exe', 'SYSTEM', 0, 5240, '4'],
];

const NETWORK = [
  ['本地连接', 'Realtek RTL8139 Family PCI Fast Ethernet NIC', '100 Mbps', '已连接'],
  ['1394 连接', 'VIA OHCI Compliant IEEE 1394 Host Controller', '400 Mbps', '已断开'],
];

export function open() {
  const tabsBar = el('div', { class: 'tm-tabs' });
  const panel = el('div', { class: 'tm-panel' });
  const tm = el('div', { class: 'tm' }, tabsBar, panel);
  const body = el('div', { class: 'xp-window-body', style: { padding: '0' } }, tm);

  const win = runtime.wm.open({
    id: `tm-${++counter}`,
    appId: `tm-${counter}`,
    title: 'Windows 任务管理器',
    icon: 'taskManager',
    w: 460,
    h: 520,
    minW: 400,
    minH: 380,
    body,
    statusbar: [{ text: '进程数：16' }, { text: 'CPU 使用：3%', grow: true }, { text: '提交更改：128M / 494M' }],
    menubar: [
      { label: '文件(F)', items: () => [
        { label: '新建任务(运行...)(N)', onClick: () => runtime.launch('run') },
        { separator: true },
        { label: '关闭(C)', onClick: () => win.close() },
      ] },
      { label: '选项(O)', items: () => [
        { label: '前端显示(A)', checked: false },
        { label: '最小化时隐藏(H)', checked: false },
      ] },
      { label: '查看(V)', items: () => [
        { label: '刷新(R)', accel: 'F5', onClick: () => refresh() },
        { label: '更新速度(U)', items: [{ label: '高' }, { label: '正常', checked: true }, { label: '低' }, { label: '暂停' }] },
      ] },
      { label: '帮助(H)', items: () => [
        { label: '任务管理器帮助', onClick: () => dialog({ title: '任务管理器', message: '这里看到的是这台 2001 年的电脑的进程表。\n真的结束进程是做不到的，但按钮会给你应有的仪式感。', icon: 'taskManager' }) },
      ] },
    ],
  });

  let active = 'apps';
  let selectedProc = -1;
  let cpuHist = Array.from({ length: 60 }, () => 2 + Math.random() * 6);
  let memHist = Array.from({ length: 60 }, () => 118 + Math.random() * 12);
  let timer = 0;

  const TABS = [
    { id: 'apps', label: '应用程序' },
    { id: 'proc', label: '进程' },
    { id: 'perf', label: '性能' },
    { id: 'net', label: '联网' },
    { id: 'users', label: '用户' },
  ];

  function renderTabs() {
    tabsBar.replaceChildren();
    for (const t of TABS) {
      const node = el('button', { class: `tm-tab${t.id === active ? ' active' : ''}`, text: t.label });
      node.addEventListener('click', () => { active = t.id; render(); });
      tabsBar.append(node);
    }
  }

  function render() {
    renderTabs();
    panel.replaceChildren();
    clearInterval(timer);
    timer = 0;
    if (active === 'apps') renderApps();
    else if (active === 'proc') renderProcs();
    else if (active === 'perf') renderPerf();
    else if (active === 'net') renderNet();
    else renderUsers();
  }

  function renderApps() {
    const list = el('div', { class: 'tm-list' });
    const wins = runtime.wm.windows.filter((w) => !w.spec.title.includes('任务管理器'));
    const rows = wins.map((w) => ({ name: w.spec.title, status: w.state === 'min' ? '正在运行' : '正在运行', win: w }));
    rows.forEach((row, i) => {
      const node = el('div', { class: `tm-row${i === 0 ? ' sel' : ''}` },
        el('span', { text: row.name }),
        el('span', { text: row.status }),
        el('span', { text: '' }));
      node.addEventListener('click', () => {
        for (const n of list.children) n.classList.remove('sel');
        node.classList.add('sel');
      });
      node.addEventListener('dblclick', () => { row.win.restore(); row.win.focus(); });
      list.append(node);
    });
    if (!rows.length) list.append(el('div', { class: 'tm-row', style: { color: '#888' } }, el('span', { text: '（没有正在运行的程序）' })));

    const foot = el('div', { class: 'tm-foot' },
      el('span', { class: 'spacer' }),
      el('button', { class: 'xp-btn', text: '结束任务(E)', onclick: async () => {
        const sel = list.querySelector('.sel');
        if (!sel) return;
        const idx = Array.from(list.children).indexOf(sel);
        const row = rows[idx];
        if (!row) return;
        if (await confirmBox(`要结束「${row.name}」吗？\n\n如果结束这个程序，可能会丢失数据。`, '任务管理器')) row.win.close();
        render();
      } }),
      el('button', { class: 'xp-btn', text: '切换至(S)', onclick: () => {
        const sel = list.querySelector('.sel');
        const idx = sel ? Array.from(list.children).indexOf(sel) : -1;
        rows[idx]?.win.restore();
      } }),
      el('button', { class: 'xp-btn', text: '新任务(N)...', onclick: () => runtime.launch('run') }));

    panel.append(
      el('div', { class: 'tm-head', style: { display: 'flex', gap: '8px' } }, el('span', { text: '任务', style: { flex: '1' } }), el('span', { text: '状态', style: { width: '76px' } })),
      list, el('div', { style: { height: '2px' } }), foot);
    win.setStatus([{ text: `进程数：16` }, { text: `应用程序：${rows.length}`, grow: true }, { text: 'CPU 使用：3%' }]);
  }

  function renderProcs() {
    const list = el('div', { class: 'tm-list' });
    PROCS.forEach((p, i) => {
      const node = el('div', { class: `tm-row${i === selectedProc ? ' sel' : ''}` },
        el('span', { text: p[0] }), el('span', { text: `${p[2]}%` }), el('span', { text: `${p[3]} K` }));
      node.addEventListener('click', () => {
        selectedProc = i;
        for (const n of list.children) n.classList.remove('sel');
        node.classList.add('sel');
      });
      list.append(node);
    });
    const foot = el('div', { class: 'tm-foot' },
      el('span', { class: 'spacer' }),
      el('button', { class: 'xp-btn', text: '结束进程(E)', onclick: async () => {
        const p = PROCS[selectedProc];
        if (!p) { dialog({ title: '任务管理器', message: '请先选择一个进程。', icon: 'warning' }); return; }
        if (p[0].startsWith('System') || p[0].endsWith('.exe') === false) {
          dialog({ title: '任务管理器', message: `拒绝访问：无法结束关键系统进程「${p[0]}」。`, icon: 'error' });
          return;
        }
        if (await confirmBox(`结束进程「${p[0]}」会丢弃它的未保存数据。\n\n确实要结束吗？`, '任务管理器警告')) {
          dialog({ title: '任务管理器', message: `进程「${p[0]}」已结束（其实它还活着）。`, icon: 'info' });
        }
      } }));

    panel.append(
      el('div', { class: 'tm-head tm-grid3' }, el('span', { text: '映像名称' }), el('span', { text: 'CPU' }), el('span', { text: '内存使用' })),
      list, el('div', { style: { height: '2px' } }), foot);
    win.setStatus([{ text: '进程数：16' }, { text: 'CPU 使用：3%', grow: true }, { text: '提交更改：128M / 494M' }]);
  }

  function renderPerf() {
    const cpuCanvas = el('canvas', { class: 'tm-chart', height: 120 });
    const memCanvas = el('canvas', { class: 'tm-chart', height: 90 });
    const cpuText = el('div', { class: 'tm-big', text: 'CPU 使用率：3%' });
    const memText = el('div', { class: 'tm-big', text: 'PF 使用率：26%' });

    const meters = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
      el('div', { class: 'tm-meter' }, el('span', { text: '物理内存 (K)', style: { width: '92px' } }),
        el('div', { class: 'bar' }, el('i', { style: { width: '26%' } })), el('span', { text: '总计 523760' })),
      el('div', { class: 'tm-meter' }, el('span', { text: '核心内存 (K)', style: { width: '92px' } }),
        el('div', { class: 'bar' }, el('i', { style: { width: '41%' } })), el('span', { text: '总量 30216' })),
      el('div', { class: 'tm-meter' }, el('span', { text: '句柄数', style: { width: '92px' } }),
        el('div', { class: 'bar' }, el('i', { style: { width: '18%' } })), el('span', { text: '6438' })));

    panel.append(el('div', { style: { display: 'flex', gap: '18px' } }, el('div', { style: { flex: '1' } }, cpuText, cpuCanvas),
      el('div', { style: { flex: '1' } }, memText, memCanvas)), meters);

    const drawChart = (canvas, data, color) => {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth || 400;
      const h = canvas.clientHeight || 120;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      const ctx = canvas.getContext('2d');
      ctx.scale(dpr, dpr);
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(0,255,60,.18)';
      ctx.lineWidth = 1;
      for (let x = 0; x < w; x += w / 10) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
      for (let y = 0; y < h; y += h / 5) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
      ctx.beginPath();
      data.forEach((v, i) => {
        const x = (i / (data.length - 1)) * w;
        const y = h - (v / 100) * h;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      });
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.lineTo(w, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      ctx.fillStyle = color.replace('rgb', 'rgba').replace(')', ',.16)');
      ctx.fill();
    };

    const tick = () => {
      cpuHist.push(Math.max(1, Math.min(92, cpuHist[cpuHist.length - 1] + (Math.random() - 0.5) * 12)));
      cpuHist.shift();
      memHist.push(Math.max(100, Math.min(220, memHist[memHist.length - 1] + (Math.random() - 0.5) * 8)));
      memHist.shift();
      drawChart(cpuCanvas, cpuHist, 'rgb(60,220,90)');
      drawChart(memCanvas, memHist.map((v) => v / 2.4), 'rgb(90,180,255)');
      const cur = Math.round(cpuHist[cpuHist.length - 1]);
      cpuText.textContent = `CPU 使用率：${cur}%`;
      win.setStatus([{ text: '进程数：16' }, { text: `CPU 使用：${cur}%`, grow: true }, { text: `提交更改：${Math.round(memHist[memHist.length - 1])}M / 494M` }]);
    };
    tick();
    timer = setInterval(tick, 900);
  }

  function renderNet() {
    const list = el('div', { class: 'tm-list' });
    list.append(el('div', { class: 'tm-head', style: { display: 'grid', gridTemplateColumns: '1fr 130px 90px' } },
      el('span', { text: '适配器' }), el('span', { text: '网络利用率' }), el('span', { text: '状态' })));
    for (const n of NETWORK) {
      list.append(el('div', { class: 'tm-row', style: { gridTemplateColumns: '1fr 130px 90px' } },
        el('span', { text: n[0] }), el('span', { text: n[3] === '已连接' ? `${(Math.random() * 2).toFixed(2)}%` : '0%' }), el('span', { text: n[3] })));
    }
    const chart = el('canvas', { class: 'tm-chart', height: 110 });
    panel.append(list, el('div', { style: { fontWeight: 'bold', color: '#333' } }, el('span', { text: '本地连接' })), chart);
    const ctx = chart.getContext('2d');
    setTimeout(() => {
      const dpr = window.devicePixelRatio || 1;
      chart.width = (chart.clientWidth || 400) * dpr;
      chart.height = (chart.clientHeight || 110) * dpr;
      ctx.scale(dpr, dpr);
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, chart.width, chart.height);
      ctx.strokeStyle = 'rgb(255,210,70)';
      ctx.beginPath();
      for (let x = 0; x < (chart.clientWidth || 400); x += 3) {
        ctx.lineTo(x, (chart.clientHeight || 110) - 4 - Math.random() * 22);
      }
      ctx.stroke();
    }, 30);
    win.setStatus([{ text: '网络：本地连接' }, { text: '已连接，速度 100.0 Mbps', grow: true }, { text: '状态：正常' }]);
  }

  function renderUsers() {
    panel.append(el('div', { class: 'tm-head', style: { display: 'grid', gridTemplateColumns: '1fr 100px 100px' } },
      el('span', { text: '用户' }), el('span', { text: '标识' }), el('span', { text: '状态' })),
      el('div', { class: 'tm-row', style: { gridTemplateColumns: '1fr 100px 100px' } },
        el('span', { text: 'Administrator' }), el('span', { text: '1' }), el('span', { text: '运行中' })));
    panel.append(el('div', { style: { flex: '1' } }));
    win.setStatus([{ text: '用户：1' }, { text: 'Administrator 已登录', grow: true }]);
  }

  const refresh = () => render();
  const onKey = (e) => {
    if (win.wm.active !== win) return;
    if (e.key === 'F5') { e.preventDefault(); render(); }
  };
  document.addEventListener('keydown', onKey);
  win.spec.onBeforeClose = () => { clearInterval(timer); document.removeEventListener('keydown', onKey); return true; };

  render();
  return win;
}
