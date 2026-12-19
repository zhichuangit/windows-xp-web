// 一批「控制面板小工具」：都做成 XP 那种小属性窗口，尽量让每个开关都能真的动一下。
import { runtime } from '../shell/runtime.js';
import { el } from '../shell/dom.js';
import { iconImg } from '../shell/icons.js';
import { dialog, alertBox, confirmBox, promptBox } from '../shell/dialog.js';

let seq = 0;

/** 通用小窗口：标题 + 内容 + 底部按钮。 */
function panel({ title, icon, w = 420, h = 360, menubar, content, buttons = [], status }) {
  const body = el('div', { class: 'xp-window-body', style: { padding: '0', background: '#ece9d8' } }, content);
  if (buttons.length) {
    body.append(el('div', { class: 'dlg-buttons', style: { padding: '0 10px 10px' } },
      ...buttons.map((b) => el('button', { class: b.primary ? 'primary' : '', text: b.label, onclick: b.onClick }))));
  }
  return runtime.wm.open({
    id: `${title}-${++seq}`,
    appId: `${title}-${seq}`,
    title, icon, w, h,
    minW: Math.min(320, w), minH: 220,
    resizable: false, maximizable: false,
    body, menubar, statusbar: status,
  });
}

const field = (label, control, hint) => el('div', { style: { display: 'grid', gridTemplateColumns: '128px 1fr', gap: '4px 8px', alignItems: 'center', margin: '6px 0' } },
  el('label', { text: label, style: { color: '#333' } }), control,
  hint ? el('div', null) : null, hint ? el('div', { text: hint, style: { color: '#666', fontSize: '10px' } }) : null);

const pad = (children) => el('div', { style: { padding: '12px 14px', font: '11px var(--xp-font)', color: '#333' } }, ...children);

// ------------------------------------------------------------ 添加或删除程序
export function addRemove() {
  const PROGRAMS = [
    { icon: 'ttplayer', name: 'windows-xp-web', size: '3.62MB', used: '经常使用', date: '2001-10-25' },
    { icon: 'ie', name: 'Internet Explorer 6', size: '32.4MB', used: '经常使用', date: '2001-8-24' },
    { icon: 'wmp', name: 'Windows Media Player 9 Series', size: '12.8MB', used: '经常使用', date: '2001-10-25' },
    { icon: 'minesweeper', name: '扫雷', size: '119KB', used: '很少使用', date: '2001-8-24' },
    { icon: 'solitaire', name: '纸牌', size: '356KB', used: '很少使用', date: '2001-8-24' },
    { icon: 'wordpad', name: '写字板', size: '216KB', used: '偶尔使用', date: '2001-8-24' },
    { icon: 'movieMaker', name: 'Windows Movie Maker', size: '8.1MB', used: '很少使用', date: '2001-9-1' },
    { icon: 'outlook', name: 'Outlook Express 6', size: '9.7MB', used: '偶尔使用', date: '2001-8-24' },
    { icon: 'messenger', name: 'Windows Messenger 4.5', size: '4.3MB', used: '很少使用', date: '2001-10-1' },
    { icon: 'cmd', name: '命令提示符', size: '412KB', used: '偶尔使用', date: '2001-8-24' },
  ];
  const side = el('div', { class: 'ar-side' },
    el('button', { class: 'active', text: '更改或删除程序', onclick: () => {} }),
    el('button', { text: '添加新程序', onclick: () => dialog({ title: '添加新程序', message: '这台电脑的软驱（A:）是空的，光驱（D:）里也没有光盘。\n\n请插入安装光盘后重试。', icon: 'warning' }) }),
    el('button', { text: '添加/删除 Windows 组件', onclick: () => dialog({ title: 'Windows 组件向导', message: '组件向导需要 Windows XP 安装光盘（Service Pack 3）。\n\n这台 2001 年的电脑没有光驱。', icon: 'info' }) }));
  const list = el('div', { class: 'ar-list' });
  let sel = -1;
  PROGRAMS.forEach((p, i) => {
    const row = el('div', { class: 'ar-row' },
      iconImg(p.icon, 32),
      el('div', null, el('div', { class: 'nm', text: p.name }), el('div', { style: { color: '#666', fontSize: '10px' } }, `${p.used}　上次使用日期：${p.date}`)),
      el('div', { class: 'sz', text: p.size }),
      el('div', { text: '' }));
    row.addEventListener('click', () => {
      sel = i;
      for (const n of list.children) n.classList.remove('sel');
      row.classList.add('sel');
    });
    row.addEventListener('dblclick', () => dialog({ title: p.name, message: `要删除「${p.name}」吗？\n\n删除后这台电脑就少了一点 2001 年的味道。`, icon: 'question', buttons: [{ label: '是', value: 'y', primary: true }, { label: '否', value: 'n' }] })
      .then((v) => { if (v === 'y') alertBox('卸载程序无法运行：安装日志已丢失。', '添加或删除程序', 'error'); }));
    list.append(row);
  });
  const box = el('div', { class: 'ar' }, side,
    el('div', { style: { padding: '0 10px', fontSize: '10px', color: '#666' } }, '当前安装的程序：',
      el('span', { style: { float: 'right' } }, '排序(S)：名称')),
    list,
    el('div', { class: 'ar-foot' },
      el('button', { class: 'xp-btn', text: '更改(C)', onclick: () => (sel < 0 ? alertBox('请先选择一个程序。', '添加或删除程序') : alertBox('组件无法更改：缺少安装源。', '添加或删除程序', 'error')) }),
      el('button', { class: 'xp-btn', text: '删除(R)', onclick: () => (sel < 0 ? alertBox('请先选择一个程序。', '添加或删除程序') : alertBox(`无法删除「${PROGRAMS[sel].name}」：文件正在使用中。`, '添加或删除程序', 'error')) })));
  return panel({ title: '添加或删除程序', icon: 'addRemove', w: 560, h: 480, content: box, status: [{ text: '当前安装的程序：10', grow: true }] });
}

// ------------------------------------------------------------ 设备管理器
export function devicemgr() {
  const TREE = [
    { name: 'IDE ATA/ATAPI 控制器', kids: ['VIA Bus Master IDE Controller', '主要 IDE 通道', '次要 IDE 通道'] },
    { name: '声音、视频和游戏控制器', kids: ['SoundMAX Integrated Digital Audio', '音频编码解码器', '视频编码解码器'] },
    { name: '显示卡', kids: ['NVIDIA GeForce2 MX 400'] },
    { name: '网络适配器', kids: ['Realtek RTL8139 Family PCI Fast Ethernet NIC'] },
    { name: '磁盘驱动器', kids: ['ST340016A'] },
    { name: '键盘', kids: ['标准 101/102 键或 Microsoft 自然键盘'] },
    { name: '鼠标和其他指针设备', kids: ['Microsoft PS/2 Mouse'] },
    { name: '通用串行总线控制器', kids: ['VIA USB Universal Host Controller', 'USB Root Hub'], warn: true },
    { name: '其他设备', kids: ['USB 设备（未知）'], warn: true },
  ];
  const list = el('div', { class: 'dm-list' });
  const expanded = new Set(TREE.map((_, i) => i));
  const draw = () => {
    list.replaceChildren();
    TREE.forEach((cat, i) => {
      const node = el('div', { class: 'dm-node' },
        el('span', { class: 'tw', text: expanded.has(i) ? '−' : '+' }),
        cat.warn ? el('span', { class: 'dm-warn', text: '⚠ ' }) : null,
        cat.name);
      node.addEventListener('click', () => { expanded.has(i) ? expanded.delete(i) : expanded.add(i); draw(); });
      list.append(node);
      if (expanded.has(i)) {
        for (const kid of cat.kids) {
          const child = el('div', { class: 'dm-node child' },
            cat.warn ? el('span', { class: 'dm-warn', text: '⚠ ' }) : iconImg('systemProperties', 16),
            el('span', { text: ` ${kid}` }));
          child.addEventListener('click', () => {
            for (const n of list.querySelectorAll('.dm-node')) n.classList.remove('sel');
            child.classList.add('sel');
            dialog({ title: `${kid} 属性`, message: `设备类型：${cat.name}\n制造商：（标准系统设备）\n位置：PCI 总线 0，设备 7，功能 1\n\n设备状态：这个设备运转正常。`, icon: 'systemProperties' });
          });
          list.append(child);
        }
      }
    });
  };
  draw();
  const content = el('div', { class: 'dm', style: { height: '100%' } }, list);
  return panel({ title: '设备管理器', icon: 'systemProperties', w: 520, h: 480, content, status: [{ text: '2 个设备有问题（黄色感叹号）', grow: true }] });
}

// ------------------------------------------------------------ 字体
export function fontsApp() {
  const FONTS = [
    ['宋体', 'SimSun', 12], ['新宋体', 'NSimSun', 12], ['黑体', 'SimHei', 12], ['楷体_GB2312', 'KaiTi_GB2312', 12],
    ['仿宋_GB2312', 'FangSong_GB2312', 12], ['隶书', 'LiSu', 12], ['幼圆', 'YouYuan', 12],
    ['Tahoma', 'Tahoma', 11], ['Microsoft Sans Serif', 'Microsoft Sans Serif', 11],
    ['Times New Roman', 'Times New Roman', 12], ['Courier New', 'Courier New', 12],
    ['Lucida Console', 'Lucida Console', 11], ['Wingdings', 'Wingdings', 14],
  ];
  const list = el('div', { class: 'fn-list' });
  let sel = 0;
  const sample = el('div', {
    style: {
      flex: 'none', height: '96px', margin: '0 10px 10px', border: '1px solid #7f9db9', background: '#fff',
      padding: '10px 12px', fontSize: '22px', lineHeight: '1.5', overflow: 'hidden',
    },
  });
  const paint = () => {
    const f = FONTS[sel];
    sample.style.fontFamily = `"${f[1]}", serif`;
    sample.textContent = 'AaBbCc 0123 windows-xp-web，2001 年 10 月 25 日。';
    for (const node of list.children) node.classList.toggle('sel', Number(node.dataset.i) === sel);
  };
  FONTS.forEach((f, i) => {
    const row = el('div', { class: 'fn-row', dataset: { i } },
      el('span', { text: f[0] }), el('span', { text: f[1] }), el('span', { text: 'TrueType' }));
    row.addEventListener('click', () => { sel = i; paint(); });
    list.append(row);
  });
  paint();
  const content = el('div', { style: { display: 'flex', flexDirection: 'column', height: '100%', background: '#ece9d8' } },
    el('div', { class: 'fn-row', style: { flex: 'none', fontWeight: 'bold', background: 'var(--xp-face)', borderBottom: '1px solid #c9c5b6' } },
      el('span', { text: '名称' }), el('span', { text: '文件名' }), el('span', { text: '类型' })),
    list, sample);
  return panel({
    title: '字体', icon: 'fonts', w: 480, h: 460, content,
    menubar: [{ label: '文件(F)', items: () => [{ label: '安装新字体(I)...', onClick: () => alertBox('这台电脑没有软驱，也不支持网络安装字体。', '添加字体', 'warning') }] }],
    status: [{ text: `${FONTS.length} 个字体`, grow: true }],
  });
}

// ------------------------------------------------------------ 打印机和传真
export function printers() {
  const PRINTERS = [
    { icon: 'printers', name: 'HP LaserJet 6L', meta: '就绪　默认打印机', jobs: 0 },
    { icon: 'printers', name: 'Fax', meta: '就绪　传真', jobs: 0 },
    { icon: 'printers', name: 'Microsoft Office Document Image Writer', meta: '脱机', jobs: 2 },
  ];
  const list = el('div', { class: 'pr-list' });
  PRINTERS.forEach((p) => {
    const row = el('div', { class: 'pr-row' }, iconImg(p.icon, 32),
      el('div', null, el('div', { text: p.name }), el('div', { class: 'meta', text: p.meta })));
    row.addEventListener('click', () => {
      for (const n of list.children) n.classList.remove('sel');
      row.classList.add('sel');
    });
    row.addEventListener('dblclick', () => {
      if (p.jobs) dialog({ title: `${p.name} - 正在打印`, message: `文档名　　　　状态　　　所有者　　页数\nA4 报告.doc　　正在打印　Administrator　1\n测试页　　　　 排队中　　Administrator　1\n\n提示：打印机没有连上，队列永远停在这里。`, icon: 'printers' });
      else dialog({ title: p.name, message: `状态：${p.meta}\n型号：HP LaserJet 6L\n端口：LPT1:\n\n打印测试页？`, icon: 'printers', buttons: [{ label: '打印测试页', value: 'p', primary: true }, { label: '取消', value: null }] })
        .then((v) => { if (v === 'p') alertBox('没有检测到打印机，打印测试页失败。', '打印机', 'warning'); });
    });
    list.append(row);
  });
  const content = el('div', { style: { display: 'flex', flexDirection: 'column', height: '100%', background: '#ece9d8' } },
    el('div', { style: { padding: '8px 10px', color: '#1f4f9c', fontWeight: 'bold' } }, '打印机'),
    list,
    el('div', { style: { padding: '10px' } }, el('button', { class: 'xp-btn', text: '添加打印机', onclick: () => alertBox('未找到即插即用打印机。\n请确认打印机已开机并连接好。', '添加打印机向导', 'warning') })));
  return panel({ title: '打印机和传真', icon: 'printers', w: 500, h: 400, content, status: [{ text: '3 个打印机', grow: true }] });
}

// ------------------------------------------------------------ 用户账户
export function userAccounts() {
  const content = el('div', { class: 'ua-wrap' },
    el('div', { class: 'ua-head' },
      iconImg('userAccounts', 48),
      el('div', null,
        el('b', { text: 'Administrator' }),
        el('div', { style: { color: '#666' } }, '计算机管理员　密码保护'),
        el('div', { style: { color: '#666' } }, '上次登录：2001 年 10 月 25 日 9:14'))),
    el('div', { style: { borderTop: '1px solid #cdd8e8', margin: '10px 0' } }),
    el('div', { style: { color: '#333' } }, '挑选一项任务：'),
    el('div', { class: 'ua-tasks' },
      el('a', { text: '更改我的图片', onclick: () => dialog({ title: '更改图片', message: '这台电脑只有一张用户图片：那个 2×2 像素的笑脸。\n它已经陪了 Administrator 很多年。', icon: 'userAccounts' }) }),
      el('a', { text: '更改我的密码', onclick: () => promptBox('请输入新密码：', '', '更改密码').then((v) => { if (v != null) alertBox('密码已更改。（其实没有存到任何地方）', '用户账户', 'success'); }) }),
      el('a', { text: '更改我的名称', onclick: () => alertBox('Administrator 是内置账户，不能改名。', '用户账户', 'warning') }),
      el('a', { text: '更改我的账户类型', onclick: () => alertBox('这台电脑上只有一个账户，不能再降级了。', '用户账户', 'warning') }),
      el('a', { text: '管理我的网络密码', onclick: () => alertBox('存储的用户名和密码：\n（空）', '存储的用户名和密码') })));
  return panel({ title: '用户账户', icon: 'userAccounts', w: 460, h: 420, content });
}

// ------------------------------------------------------------ 安全中心
export function securityCenter() {
  const state = { fw: true, au: true, av: false };
  const wrap = el('div', { class: 'sc-wrap' });
  const draw = () => {
    wrap.replaceChildren(
      el('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' } },
        iconImg(state.fw && state.au ? 'success' : 'warning', 32),
        el('div', null,
          el('div', { style: { fontWeight: 'bold', color: state.fw && state.au ? '#107c10' : '#b40000' } }, state.fw && state.au ? '安全中心 - 一切正常' : '安全中心 - 有项目需要您的注意'),
          el('div', { style: { color: '#666', fontSize: '10px' } }, 'Windows 会检查防火墙、自动更新与病毒防护'))),
      el('div', { class: 'sc-row', onclick: () => { state.fw = !state.fw; draw(); } },
        iconImg('security', 32),
        el('div', null,
          el('div', null, '防火墙：', el('span', { class: state.fw ? 'st sc-ok' : 'st sc-off', text: state.fw ? '启用' : '关闭' })),
          el('div', { style: { color: '#666', fontSize: '10px' } }, '点这一行可以开关 Windows 防火墙（并不会真的拦截什么）'))),
      el('div', { class: 'sc-row', onclick: () => { state.au = !state.au; draw(); } },
        iconImg('windowsUpdate', 32),
        el('div', null,
          el('div', null, '自动更新：', el('span', { class: state.au ? 'st sc-ok' : 'st sc-off', text: state.au ? '自动' : '已关闭' })),
          el('div', { style: { color: '#666', fontSize: '10px' } }, '每天 3:00 检查更新'))),
      el('div', { class: 'sc-row', onclick: () => { state.av = !state.av; draw(); } },
        iconImg('security', 32),
        el('div', null,
          el('div', null, '病毒防护：', el('span', { class: state.av ? 'st sc-ok' : 'st sc-off', text: state.av ? '已启用' : '未监视' })),
          el('div', { style: { color: '#666', fontSize: '10px' } }, '未安装防病毒软件。要现在去下载一个吗？'))),
      el('div', { style: { color: '#666', marginTop: '10px' } }, '提示：2001 年的病毒大多不会跑在浏览器里。'));
  };
  draw();
  return panel({ title: 'Windows 安全中心', icon: 'security', w: 460, h: 400, content: wrap });
}

// ------------------------------------------------------------ Windows Update
export function winUpdate() {
  const status = el('div', { style: { marginBottom: '10px' } }, '正在查找适用于您计算机的最新更新...');
  const bar = el('div', { style: { height: '16px', border: '1px solid #7f9db9', background: '#fff', width: '100%', position: 'relative' } },
    el('div', { style: { height: '100%', width: '0%', background: 'repeating-linear-gradient(90deg,#3f8fe0 0 10px,#2f7ac8 10px 20px)', transition: 'width .3s' } }));
  const log = el('div', { style: { marginTop: '10px', color: '#444', fontSize: '10px', lineHeight: '1.8' } });
  const content = el('div', { style: { padding: '14px 16px', font: '11px var(--xp-font)', color: '#333' } }, status, bar, log);
  const win = panel({ title: 'Windows Update', icon: 'windowsUpdate', w: 460, h: 320, content, status: [{ text: '正在检查更新...', grow: true }] });
  let pct = 0;
  const steps = ['正在连接到 v4.windowsupdate.microsoft.com...', '正在下载更新代理...', '正在扫描已安装的组件...', '正在检查 Service Pack 3 之后的更新...'];
  const timer = setInterval(() => {
    pct = Math.min(100, pct + 8);
    bar.firstChild.style.width = `${pct}%`;
    log.append(el('div', { text: `· ${steps[Math.min(steps.length - 1, Math.floor(pct / 26))]}` }));
    if (pct >= 100) {
      clearInterval(timer);
      status.textContent = '检查完成：没有可用的更新。';
      status.style.color = '#107c10';
      log.append(el('div', { text: '· 这台计算机已经是最新状态。' }));
      log.append(el('div', { text: '· 最后一次成功检查：2001 年 10 月 25 日。' }));
      win.setStatus([{ text: '没有可用更新', grow: true }]);
    }
  }, 320);
  win.spec.onBeforeClose = () => { clearInterval(timer); return true; };
  return win;
}

// ------------------------------------------------------------ 网络连接
export function netConnections() {
  const conns = [
    { icon: 'network', name: '本地连接', meta: '已连接上　100.0 Mbps', kind: 'lan' },
    { icon: 'network', name: '1394 连接', meta: '网络电缆没有插好', kind: '1394' },
  ];
  const grid = el('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '18px', padding: '16px', background: '#fff', height: '100%' } });
  conns.forEach((c) => {
    const node = el('div', { style: { width: '96px', textAlign: 'center', cursor: 'pointer' } },
      iconImg(c.icon, 32), el('div', { style: { marginTop: '4px' } }, c.name),
      el('div', { style: { color: '#666', fontSize: '10px' } }, c.meta));
    node.addEventListener('dblclick', () => dialog({ title: `${c.name} 状态`, message: c.kind === 'lan'
      ? '常规\n状态：已连接上\n持续时间：00:12:41\n速度：100.0 Mbps\n\n活动\n发送：1,204 字节　接收：18,442 字节'
      : '常规\n状态：网络电缆没有插好\n\n请确认网线两端都已插好。', icon: 'network', buttons: [{ label: '属性', value: 'p', primary: true }, { label: '确定', value: null }] })
      .then((v) => { if (v === 'p') alertBox('不能修改此连接的属性：需要管理员权限。', '本地连接 属性', 'warning'); }));
    grid.append(node);
  });
  return panel({ title: '网络连接', icon: 'network', w: 480, h: 320, content: grid, status: [{ text: '2 个连接', grow: true }] });
}

// ------------------------------------------------------------ Internet 选项
export function inetOptions() {
  const tab = el('div', { style: { display: 'flex', gap: '2px', padding: '6px 8px 0' } });
  const panelBox = el('div', { style: { flex: '1', minHeight: '0', overflow: 'auto', padding: '12px 14px', background: '#fff', border: '1px solid #a0a0a0', margin: '0 8px 8px', font: '11px var(--xp-font)', color: '#333' } });
  const TABS = {
    '常规': () => [
      el('div', { style: { marginBottom: '6px', fontWeight: 'bold' } }, '主页'),
      field('地址(R)：', el('input', { value: 'http://www.msn.com/', style: { width: '100%', font: '11px var(--xp-font)' } })),
      el('div', { style: { margin: '10px 0 6px', fontWeight: 'bold' } }, 'Internet 临时文件'),
      el('div', { style: { display: 'flex', gap: '6px' } },
        el('button', { class: 'xp-btn', text: '删除 Cookies(I)', onclick: () => alertBox('已删除 0 个 Cookie。', 'Internet 选项', 'success') }),
        el('button', { class: 'xp-btn', text: '删除文件(F)', onclick: () => alertBox('已删除 Internet 临时文件。\n（占用 0 字节）', 'Internet 选项', 'success') })),
    ],
    '安全': () => [el('div', { text: '为不同区域的 Web 内容指定安全设置。' }),
      el('div', { style: { marginTop: '8px' } }, 'Internet　自定义级别：中'),
      el('div', { style: { marginTop: '4px', color: '#666' } }, '此区域允许运行 ActiveX 控件（仅在 2001 年成立）。')],
    '隐私': () => [el('div', { text: '设置：中' }), el('div', { style: { color: '#666', marginTop: '6px' } }, '阻止来自没有紧凑隐私策略的网站 Cookie。')],
    '内容': () => [el('div', { text: '分级审查：已启用（成人内容受限）' }), el('div', { style: { color: '#666', marginTop: '6px' } }, '证书：0 个　个人信息自动完成：关闭')],
    '连接': () => [el('div', { text: '拨号和虚拟专用网络设置' }), el('div', { style: { marginTop: '6px' } }, '　本地连接　局域网'), el('div', { style: { color: '#666', marginTop: '6px' } }, '拨号设置：没有拨号连接（这台电脑没有装调制解调器）。')],
    '程序': () => [el('div', { text: 'HTML 编辑器：记事本' }), el('div', { style: { marginTop: '4px' } }, '电子邮件：Outlook Express'), el('div', { style: { marginTop: '4px' } }, 'Internet 呼叫：Windows Messenger')],
    '高级': () => [el('div', { text: '☑ 显示友好的 HTTP 错误消息' }), el('div', {}, '☑ 播放网页中的动画'),
      el('div', {}, '☑ 启用脚本调试' ), el('div', {}, '☐ 使用 SSL 2.0'), el('div', { style: { color: '#666', marginTop: '6px' } }, '还原默认设置(R)')],
  };
  let active = '常规';
  const renderTabs = () => {
    tab.replaceChildren();
    Object.keys(TABS).forEach((name) => {
      const b = el('button', { class: `tm-tab${name === active ? ' active' : ''}`, text: name });
      b.addEventListener('click', () => { active = name; renderTabs(); paint(); });
      tab.append(b);
    });
  };
  const paint = () => { panelBox.replaceChildren(...TABS[active]()); };
  renderTabs();
  paint();
  const content = el('div', { style: { display: 'flex', flexDirection: 'column', height: '100%', background: '#ece9d8' } }, tab, panelBox);
  return panel({
    title: 'Internet 选项', icon: 'ie', w: 460, h: 440, content,
    buttons: [
      { label: '确定', primary: true, onClick: () => alertBox('设置已保存。（这个页面本来也没有真正可保存的项）', 'Internet 选项', 'success') },
      { label: '取消', onClick: () => {} },
      { label: '应用(A)', onClick: () => {} },
    ],
  });
}

// ------------------------------------------------------------ 鼠标属性
export function mouseProps() {
  const CURSORS = [
    { id: 'default', label: '无（系统默认）', css: 'default' },
    { id: 'hand', label: '手形', css: 'pointer' },
    { id: 'move', label: '移动', css: 'move' },
    { id: 'wait', label: '忙', css: 'wait' },
    { id: 'text', label: '文本选择', css: 'text' },
  ];
  const sel = el('select', { style: { font: '11px var(--xp-font)' } },
    ...CURSORS.map((c) => el('option', { value: c.id, text: c.label })));
  sel.value = localStorage.getItem('xp-cursor') || 'default';
  const apply = () => {
    const c = CURSORS.find((x) => x.id === sel.value) || CURSORS[0];
    document.getElementById('desktop').style.cursor = c.css === 'default' ? '' : c.css;
    localStorage.setItem('xp-cursor', c.id);
  };
  sel.addEventListener('change', apply);
  const speed = el('input', { type: 'range', min: '1', max: '10', value: '6', style: { width: '180px' } });
  const speedLabel = el('span', { text: '中快' });
  speed.addEventListener('input', () => {
    const v = Number(speed.value);
    speedLabel.textContent = v < 3 ? '慢' : v < 6 ? '中' : v < 9 ? '中快' : '快';
    document.documentElement.style.setProperty('--xp-mouse-speed', String(v));
  });
  const content = pad([
    el('div', { style: { fontWeight: 'bold', marginBottom: '6px' } }, '按钮'),
    field('双击速度(D)：', speed, '拖动滑块，然后用当前设置双击测试区域。'),
    el('div', { style: { height: '44px', border: '1px solid #7f9db9', background: '#fff', margin: '4px 0 12px', display: 'flex', alignItems: 'center', justifyContent: 'center' } },
      el('span', { id: 'dbl-test', text: '双击这里试试', style: { color: '#666' } })),
    el('div', { style: { fontWeight: 'bold', marginBottom: '6px' } }, '指针'),
    field('方案(S)：', sel, '选择后桌面的鼠标指针会立刻换掉。'),
    el('div', { style: { color: '#666' } }, `当前：${speedLabel.textContent}　提示：这个滑块只影响观感。`),
  ]);
  const win = panel({ title: '鼠标 属性', icon: 'mouse', w: 400, h: 360, content, buttons: [{ label: '确定', primary: true, onClick: () => win.close() }, { label: '取消', onClick: () => win.close() }] });
  content.querySelector('#dbl-test').addEventListener('dblclick', (e) => { e.target.textContent = '双击成功！'; e.target.style.color = '#107c10'; });
  return win;
}

// ------------------------------------------------------------ 键盘属性
export function keyboardProps() {
  const delay = el('input', { type: 'range', min: '0', max: '3', value: '2', step: '1', style: { width: '150px' } });
  const rate = el('input', { type: 'range', min: '0', max: '31', value: '24', style: { width: '150px' } });
  const blink = el('input', { type: 'range', min: '1', max: '5', value: '3', style: { width: '150px' } });
  const test = el('input', { value: '', placeholder: '在这里按住一个键试试', style: { width: '100%', font: '11px var(--xp-font)', padding: '2px 4px' } });
  const content = pad([
    el('div', { style: { fontWeight: 'bold', marginBottom: '6px' } }, '字符重复'),
    field('重复延迟(D)：', delay),
    field('重复率(R)：', rate),
    el('div', { style: { margin: '10px 0' } }, test),
    el('div', { style: { fontWeight: 'bold', margin: '10px 0 6px' } }, '光标闪烁频率(C)'),
    field('频率：', blink),
    el('div', { style: { color: '#666' } }, '在下面的框里输入文字，可以看到重复率的效果。'),
  ]);
  const win = panel({ title: '键盘 属性', icon: 'keyboard', w: 400, h: 340, content, buttons: [{ label: '确定', primary: true, onClick: () => win.close() }, { label: '取消', onClick: () => win.close() }] });
  return win;
}

// ------------------------------------------------------------ 其余小属性页（内容为主，按钮都在）
export function folderOptions() {
  const content = pad([
    el('div', { style: { fontWeight: 'bold' } }, '任务'),
    el('div', { style: { margin: '6px 0' } }, '☑ 在文件夹中显示常见任务'),
    el('div', {}, '☑ 在文件夹中显示文件和文件夹的超链接'),
    el('div', { style: { fontWeight: 'bold', marginTop: '14px' } }, '浏览文件夹'),
    el('div', { style: { margin: '6px 0' } }, '◉ 在同一窗口中打开每个文件夹'),
    el('div', {}, '○ 在不同窗口中打开不同的文件夹'),
    el('div', { style: { fontWeight: 'bold', marginTop: '14px' } }, '单击项目的方式'),
    el('div', { style: { margin: '6px 0' } }, '◉ 通过单击打开项目（指向时选定）'),
    el('div', {}, '○ 通过双击打开项目'),
  ]);
  return panel({ title: '文件夹选项', icon: 'folder', w: 400, h: 360, content, buttons: [{ label: '确定', primary: true, onClick: () => {} }, { label: '取消' }, { label: '应用(A)' }] });
}

export function taskbarProps() {
  const content = pad([
    el('div', { style: { fontWeight: 'bold' } }, '任务栏外观'),
    el('div', { style: { margin: '6px 0' } }, '☑ 锁定任务栏'),
    el('div', {}, '☑ 自动隐藏任务栏'),
    el('div', {}, '☑ 将任务栏保持在其他窗口的前端'),
    el('div', {}, '☐ 分组相似任务栏按钮'),
    el('div', { style: { fontWeight: 'bold', marginTop: '14px' } }, '通知区域'),
    el('div', { style: { margin: '6px 0' } }, '☑ 显示时钟'),
    el('div', {}, '☑ 隐藏不活动的图标'),
  ]);
  return panel({ title: '任务栏和「开始」菜单 属性', icon: 'programs', w: 400, h: 340, content, buttons: [{ label: '确定', primary: true, onClick: () => {} }, { label: '取消' }] });
}

export function speechProps() {
  const input = el('textarea', { style: { width: '100%', height: '64px', font: '11px var(--xp-font)', padding: '4px' } }, '你好，我是 2001 年的文字转语音。');
  const content = pad([
    el('div', { style: { fontWeight: 'bold', marginBottom: '6px' } }, '语音选择'),
    field('语音(V)：', el('select', { style: { font: '11px var(--xp-font)' } }, el('option', { text: 'Microsoft Sam' }), el('option', { text: 'Microsoft Simplified Chinese' }))),
    field('速度(R)：', el('input', { type: 'range', min: '-10', max: '10', value: '0', style: { width: '150px' } })),
    el('div', { style: { margin: '10px 0 4px' } }, '预览(P)：'),
    input,
    el('div', { style: { marginTop: '8px' } },
      el('button', { class: 'xp-btn', text: '预听(V)', onclick: () => {
        const text = input.value.trim();
        if (!text) return;
        if (!('speechSynthesis' in window)) { alertBox('这台电脑没有安装语音引擎。', '语音', 'error'); return; }
        const u = new SpeechSynthesisUtterance(text);
        u.lang = /[\u4e00-\u9fa5]/.test(text) ? 'zh-CN' : 'en-US';
        speechSynthesis.cancel();
        speechSynthesis.speak(u);
      } })),
  ]);
  return panel({ title: '语音 属性', icon: 'audioDevices', w: 420, h: 380, content, buttons: [{ label: '确定', primary: true, onClick: () => {} }, { label: '取消' }] });
}

export function admTools() {
  const items = [
    { icon: 'taskManager', name: '任务管理器', app: 'taskmgr' },
    { icon: 'systemProperties', name: '事件查看器', app: 'eventviewer' },
    { icon: 'programs', name: '服务', app: 'services' },
    { icon: 'systemProperties', name: '性能', app: 'perfmon' },
    { icon: 'driveLocal', name: '计算机管理', app: 'compmgmt' },
  ];
  const list = el('div', { style: { padding: '10px 12px', background: '#fff', height: '100%', overflow: 'auto', font: '11px var(--xp-font)' } });
  items.forEach((it) => {
    const row = el('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', padding: '4px 2px', cursor: 'pointer' } },
      iconImg(it.icon, 16), it.name);
    row.addEventListener('dblclick', () => runtime.launch(it.app));
    row.addEventListener('click', () => runtime.launch(it.app));
    list.append(row);
  });
  return panel({ title: '管理工具', icon: 'taskManager', w: 420, h: 320, content: list, status: [{ text: '双击打开工具', grow: true }] });
}

export function diskCleanup() {
  const content = el('div', { style: { padding: '14px 16px', font: '11px var(--xp-font)', color: '#333' } },
    el('div', { text: '磁盘清理正在计算能在驱动器 (C:) 上释放多少空间...' }),
    el('div', { style: { height: '14px', border: '1px solid #7f9db9', background: '#fff', marginTop: '10px' } },
      el('div', { class: 'dc-bar', style: { height: '100%', width: '0%', background: 'repeating-linear-gradient(90deg,#3f8fe0 0 10px,#2f7ac8 10px 20px)', transition: 'width .4s' } })),
    el('div', { class: 'dc-result', style: { marginTop: '12px' } }));
  const win = panel({ title: '磁盘清理', icon: 'driveLocal', w: 420, h: 280, content, status: [{ text: '正在扫描...', grow: true }] });
  let pct = 0;
  const t = setInterval(() => {
    pct = Math.min(100, pct + 20);
    content.querySelector('.dc-bar').style.width = `${pct}%`;
    if (pct >= 100) {
      clearInterval(t);
      content.firstChild.textContent = '磁盘清理已完成计算。';
      content.querySelector('.dc-result').innerHTML =
        '要删除的文件：<br>　Internet 临时文件　　　1,204 KB<br>　回收站　　　　　　　　0 KB<br>　压缩旧文件　　　　　　12,884 KB<br><br>总计可释放：14,088 KB';
      win.setStatus([{ text: '共可释放 13.8 MB', grow: true }]);
    }
  }, 400);
  win.spec.onBeforeClose = () => { clearInterval(t); return true; };
  return win;
}
