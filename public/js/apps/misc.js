// 管理工具里那几个「看一眼就够」的窗口：事件查看器、服务、性能、计算机管理。
import { runtime } from '../shell/runtime.js';
import { el } from '../shell/dom.js';
import { iconImg } from '../shell/icons.js';
import { dialog } from '../shell/dialog.js';

function listWindow({ title, icon, tree, rows, w = 560, h = 440, status }) {
  const side = el('div', {
    style: {
      width: '160px', flex: 'none', background: '#fff', borderRight: '1px solid #b8cfe8',
      padding: '6px 0', font: '11px var(--xp-font)', color: '#333', overflow: 'auto',
    },
  });
  for (const item of tree) {
    side.append(el('div', {
      style: {
        padding: '3px 10px', paddingLeft: `${10 + (item.depth || 0) * 12}px`,
        background: item.active ? 'var(--xp-select)' : 'transparent', color: item.active ? '#fff' : '#333',
        cursor: 'default', whiteSpace: 'nowrap',
      },
    }, item.icon ? iconImg(item.icon, 16) : null, ` ${item.label}`));
  }
  const mid = el('div', { style: { flex: '1', display: 'flex', flexDirection: 'column', minWidth: '0' } });
  const head = el('div', {
    style: {
      display: 'flex', borderBottom: '1px solid #c9c5b6', background: 'var(--xp-face)',
      font: '11px var(--xp-font)', color: '#333', flex: 'none',
    },
  });
  for (const col of rows.columns) {
    head.append(el('div', { style: { flex: col.flex || '1', padding: '3px 6px', borderRight: '1px solid #d6d2c2' }, text: col.label }));
  }
  const body = el('div', { style: { flex: '1', overflow: 'auto', background: '#fff', font: '11px var(--xp-font)' } });
  for (const row of rows.data) {
    const line = el('div', { style: { display: 'flex', borderBottom: '1px solid #f2f2f2' } });
    row.forEach((cell, i) => {
      const col = rows.columns[i];
      line.append(el('div', { style: { flex: col.flex || '1', padding: '2px 6px', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }, text: String(cell) }));
    });
    line.addEventListener('click', () => { line.style.background = '#dce8f9'; });
    body.append(line);
  }
  const content = el('div', { style: { display: 'flex', flex: '1', minHeight: '0' } }, side, mid);
  mid.append(head, body);
  return runtime.wm.open({
    id: `${title}-${Math.random().toString(36).slice(2, 7)}`,
    appId: title,
    title, icon, w, h, minW: 420, minH: 300,
    body: el('div', { class: 'xp-window-body', style: { padding: '0' } }, content),
    statusbar: status || [{ text: `${rows.data.length} 个项目`, grow: true }],
  });
}

export function eventviewer() {
  return listWindow({
    title: '事件查看器', icon: 'systemProperties',
    tree: [
      { label: '事件查看器', icon: 'folder' },
      { label: '应用程序', depth: 1, active: true },
      { label: '安全性', depth: 1 },
      { label: '系统', depth: 1 },
    ],
    rows: {
      columns: [{ label: '类型', flex: '0 0 90px' }, { label: '日期', flex: '0 0 130px' }, { label: '来源', flex: '0 0 110px' }, { label: '事件' }],
      data: [
        ['信息', '2001-10-25 09:14:02', 'Application Error', 'windows-xp-web 已成功启动'],
        ['信息', '2001-10-25 09:14:05', 'LoadPerf', '正在加载皮肤包（143 个）'],
        ['警告', '2001-10-25 09:15:41', 'Disk', '磁盘 C: 的可用空间低于 25%'],
        ['信息', '2001-10-25 09:20:11', 'Winlogon', '用户 Administrator 登录成功'],
        ['错误', '2001-10-25 09:31:08', 'Service Control Manager', '服务「Messenger」启动失败'],
        ['信息', '2001-10-25 10:02:44', 'Tcpip', 'TCP/IP 已初始化（DHCP 分配 192.168.1.4）'],
      ],
    },
    status: [{ text: '6 个事件（1 个错误）', grow: true }],
  });
}

export function services() {
  return listWindow({
    title: '服务', icon: 'programs',
    tree: [
      { label: '服务（本地）', icon: 'programs', active: true },
      { label: '标准', depth: 1 },
      { label: '扩展', depth: 1 },
    ],
    rows: {
      columns: [{ label: '名称', flex: '0 0 150px' }, { label: '描述', flex: '1' }, { label: '状态', flex: '0 0 80px' }, { label: '启动类型', flex: '0 0 90px' }],
      data: [
        ['Alerter', '通知所选用户和计算机有关系统管理级警报', '已停止', '手动'],
        ['Automatic Updates', '启用 Windows 的自动更新', '正在运行', '自动'],
        ['ClipBook', '启用「剪贴板查看器」储存并与远程计算机共享', '已停止', '手动'],
        ['DHCP Client', '通过注册和更新 IP 地址管理网络配置', '正在运行', '自动'],
        ['Event Log', '记录程序和 Windows 发送的事件日志', '正在运行', '自动'],
        ['Messenger', '发送和接收系统管理员消息', '已停止', '已禁用'],
        ['Plug and Play', '管理设备的识别与驱动加载', '正在运行', '自动'],
        ['Print Spooler', '将文件加载到内存中以便打印', '正在运行', '自动'],
        ['Windows Audio', '管理音频设备', '正在运行', '自动'],
        ['Windows Time', '维护网络上的日期和时间同步', '已停止', '自动'],
      ],
    },
    status: [{ text: '10 项服务', grow: true }],
  });
}

export function perfmon() {
  const canvas = el('canvas', { style: { width: '100%', height: '220px', display: 'block', background: '#000' } });
  const content = el('div', { style: { flex: '1', display: 'flex', flexDirection: 'column', gap: '6px', padding: '8px', background: '#ece9d8' } },
    el('div', { style: { font: '11px var(--xp-font)', color: '#333' } }, '性能　　图表每秒刷新一次'),
    canvas,
    el('div', { style: { font: '11px var(--xp-font)', color: '#333' } }, '■ 处理器时间（绿）　■ 磁盘队列（蓝）　■ 内存页（黄）'));
  const win = runtime.wm.open({
    id: 'perfmon', appId: 'perfmon', title: '性能', icon: 'systemProperties',
    w: 560, h: 380, body: el('div', { class: 'xp-window-body', style: { padding: '0' } }, content),
    statusbar: [{ text: '计数器：处理器时间 / 磁盘队列 / 内存页', grow: true }],
  });
  const series = [[], [], []];
  const draw = () => {
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || 520;
    const h = canvas.clientHeight || 220;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(0,255,60,.14)';
    for (let x = 0; x <= w; x += w / 10) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    for (let y = 0; y <= h; y += h / 4) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    const colors = ['rgb(60,220,90)', 'rgb(90,170,255)', 'rgb(250,210,80)'];
    series.forEach((s, si) => {
      s.push(Math.max(2, Math.min(100, (s[s.length - 1] || 30) + (Math.random() - 0.5) * 18)));
      if (s.length > 120) s.shift();
      ctx.beginPath();
      s.forEach((v, i) => {
        const x = (i / 119) * w;
        const y = h - (v / 100) * h;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      });
      ctx.strokeStyle = colors[si];
      ctx.lineWidth = 1.4;
      ctx.stroke();
    });
  };
  draw();
  const t = setInterval(draw, 1000);
  win.spec.onBeforeClose = () => { clearInterval(t); return true; };
  return win;
}

export function compmgmt() {
  return listWindow({
    title: '计算机管理', icon: 'driveLocal',
    tree: [
      { label: '计算机管理（本地）', icon: 'myComputer' },
      { label: '系统工具', depth: 1, icon: 'folder' },
      { label: '事件查看器', depth: 2, active: true },
      { label: '共享文件夹', depth: 2 },
      { label: '本地用户和组', depth: 2 },
      { label: '性能日志和警报', depth: 2 },
      { label: '设备管理器', depth: 2 },
      { label: '存储', depth: 1, icon: 'folder' },
      { label: '磁盘管理', depth: 2 },
      { label: '磁盘碎片整理程序', depth: 2 },
      { label: '服务和应用程序', depth: 1, icon: 'folder' },
      { label: '服务', depth: 2 },
    ],
    rows: {
      columns: [{ label: '驱动器', flex: '0 0 110px' }, { label: '类型', flex: '0 0 110px' }, { label: '文件系统', flex: '0 0 90px' }, { label: '状态', flex: '0 0 90px' }, { label: '容量' }],
      data: [
        ['(C:)', '基本', 'FAT32', '状态良好（系统）', '8.00 GB'],
        ['(D:)', 'CD-ROM', 'CDFS', '', '0'],
        ['(A:)', '3.5 英寸软盘', 'FAT', '', '1.44 MB'],
      ],
    },
    status: [{ text: '3 个卷', grow: true }],
  });
}
